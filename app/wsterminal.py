"""Terminal in de browser via een WebSocket, voor een shell in een container (en later voor de server zelf).

Alleen de standaardbibliotheek. De aanroeper controleert eerst de sessie en de herkomst (Origin).
"""
import base64, fcntl, hashlib, json, os, pty, select, signal, struct, subprocess, termios, threading

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_TERMINALS = 5
slot = threading.Lock()
open_ = {"n": 0}


def frame(op, data=b""):
    n = len(data)
    kop = bytes([0x80 | op, n]) if n < 126 else bytes([0x80 | op, 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | op, 127]) + struct.pack(">Q", n)
    return kop + data


def lees_frames(buf):
    """Haalt volledige frames uit buf. Geeft (lijst van (op, data), rest) of None bij een ongeldig frame."""
    uit = []
    while len(buf) >= 2:
        op, masker, n, kop = buf[0] & 0x0f, buf[1] & 0x80, buf[1] & 0x7f, 2
        if n == 126:
            if len(buf) < 4:
                break
            n, kop = struct.unpack(">H", buf[2:4])[0], 4
        elif n == 127:
            if len(buf) < 10:
                break
            n, kop = struct.unpack(">Q", buf[2:10])[0], 10
        if not masker or n > 1 << 20:
            return None
        if len(buf) < kop + 4 + n:
            break
        m, data = buf[kop:kop + 4], bytearray(buf[kop + 4:kop + 4 + n])
        for k in range(len(data)):
            data[k] ^= m[k & 3]
        uit.append((op, bytes(data)))
        buf = buf[kop + 4 + n:]
    return uit, buf


def sessie(h, argv, kolommen, rijen, Fout, melding=None, env=None):
    """Verbindt de browser met het commando argv in een eigen pseudo-terminal. h is de aanvraag (BaseHTTPRequestHandler)."""
    sleutel = h.headers.get("Sec-WebSocket-Key")
    if not sleutel or h.headers.get("Upgrade", "").lower() != "websocket":
        raise Fout("Geen WebSocket-verbinding")
    with slot:
        if open_["n"] >= MAX_TERMINALS:
            raise Fout("Er zijn al te veel terminals open")
        open_["n"] += 1
    sock, meester, proc = h.connection, None, None
    try:
        antwoord = base64.b64encode(hashlib.sha1((sleutel + GUID).encode()).digest()).decode()
        sock.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Accept: {antwoord}\r\n\r\n").encode())
        sock.settimeout(None)
        if melding:   # bijvoorbeeld: de container draait niet
            sock.sendall(frame(2, ("\r\n" + melding + "\r\n").encode()))
            return
        meester, slaaf = pty.openpty()
        maat = lambda k, r: fcntl.ioctl(meester, termios.TIOCSWINSZ, struct.pack("HHHH", min(max(r, 1), 200), min(max(k, 2), 500), 0, 0))
        maat(kolommen, rijen)

        def als_terminal():
            os.setsid()
            fcntl.ioctl(0, termios.TIOCSCTTY, 0)
        proc = subprocess.Popen(argv, stdin=slaaf, stdout=slaaf, stderr=slaaf, preexec_fn=als_terminal, close_fds=True, env=env)
        os.close(slaaf)
        buf = b""
        while proc.poll() is None:
            klaar, _, _ = select.select([sock, meester], [], [], 30)
            if not klaar:
                sock.sendall(frame(9))
                continue
            if meester in klaar:
                try:
                    data = os.read(meester, 8192)
                except OSError:
                    break
                if not data:
                    break
                sock.sendall(frame(2, data))
            if sock in klaar:
                chunk = sock.recv(65536)
                if not chunk:
                    break
                buf += chunk
                r = lees_frames(buf)
                if r is None:
                    break
                frames, buf = r
                stop = False
                for op, data in frames:
                    if op == 8:
                        stop = True
                    elif op == 9:
                        sock.sendall(frame(10, data))
                    elif op in (1, 2):
                        try:
                            b = json.loads(data.decode("utf-8", "replace"))
                        except ValueError:
                            continue
                        if b.get("t") == "i" and isinstance(b.get("d"), str):
                            os.write(meester, b["d"].encode())
                        elif b.get("t") == "r":
                            try:
                                maat(int(b["c"]), int(b["r"]))
                                proc.send_signal(signal.SIGWINCH)
                            except (KeyError, TypeError, ValueError, OSError):
                                pass
                if stop:
                    break
        try:
            sock.sendall(frame(2, "\r\n[Sessie beëindigd]\r\n".encode()) + frame(8, struct.pack(">H", 1000)))
        except OSError:
            pass
    except (OSError, ValueError):
        pass
    finally:
        with slot:
            open_["n"] -= 1
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(5)
            except subprocess.TimeoutExpired:
                proc.kill()
        if meester is not None:
            try:
                os.close(meester)
            except OSError:
                pass
        h.close_connection = True
