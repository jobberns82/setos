#!/bin/sh
# Maakt setos_<versie>_all.deb
set -eu
cd "$(dirname "$0")"
V=$(cat VERSIE)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
chmod 755 "$T"
install -Dm755 app/server.py "$T/usr/lib/setos/server.py"
install -Dm644 app/wsterminal.py "$T/usr/lib/setos/wsterminal.py"
install -Dm644 app/metrics.py "$T/usr/lib/setos/metrics.py"
install -Dm644 app/composetekst.py "$T/usr/lib/setos/composetekst.py"
install -Dm644 app/appupdates.py "$T/usr/lib/setos/appupdates.py"
install -Dm644 VERSIE "$T/usr/lib/setos/VERSIE"
for f in web/*; do install -Dm644 "$f" "$T/usr/share/setos/$f"; done
install -Dm644 pakket/setos.service "$T/usr/lib/systemd/system/setos.service"
install -Dm644 pakket/setos.pam "$T/etc/pam.d/setos"
mkdir -p "$T/DEBIAN"
cat > "$T/DEBIAN/control" <<EIND
Package: setos
Version: $V
Architecture: all
Maintainer: jobberns82
Depends: python3, python3-pam, python3-yaml, systemd, samba, util-linux, fdisk, e2fsprogs, docker.io | docker-ce, docker-cli | docker.io | docker-ce-cli, docker-compose-v2 | docker-compose-plugin | docker-compose (>= 2)
Recommends: smartmontools
Description: SetOS, visueel beheerpaneel voor Debian en Ubuntu
EIND
echo /etc/pam.d/setos > "$T/DEBIAN/conffiles"
cat > "$T/DEBIAN/postinst" <<'EIND'
#!/bin/sh
set -e
getent group setos >/dev/null || groupadd --system setos
if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable setos
  systemctl restart setos
fi
EIND
cat > "$T/DEBIAN/prerm" <<'EIND'
#!/bin/sh
set -e
if [ "$1" = remove ] && [ -d /run/systemd/system ]; then
  systemctl disable --now setos
fi
# de shares van SetOS stoppen mee; de mappen en bestanden blijven staan
if [ "$1" = remove ] && [ -f /etc/samba/smb.conf ]; then
  sed -i '\|^include = /etc/samba/setos.conf$|d' /etc/samba/smb.conf
  smbcontrol all reload-config >/dev/null 2>&1 || true
fi
EIND
chmod 755 "$T/DEBIAN/postinst" "$T/DEBIAN/prerm"
dpkg-deb --root-owner-group --build "$T" "setos_${V}_all.deb"
