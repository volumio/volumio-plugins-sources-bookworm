#!/bin/sh
set -eu

LIB=/data/plugins/audio_interface/fusiondsp
OPATH=/data/INTERNAL/FusionDsp

mkdir -p "$OPATH/filters" "$OPATH/filter-sources" "$OPATH/target-curves"
mkdir -p "$OPATH/peq" "$OPATH/tools" "$OPATH/presets"
chmod -R 777 "$OPATH"
chown -R volumio "$OPATH"
chgrp -R volumio "$OPATH"

cp "$LIB"/*EQ.txt "$OPATH/peq/"
cp "$LIB/mpdignore" "$OPATH/.mpdignore"
cp "$LIB/readme.txt" "$OPATH/readme.txt"
cp "$LIB"/filters/* "$OPATH/filters/"
cp "$LIB"/target-curves/* "$OPATH/target-curves/"
cp "$LIB"/filter-sources/* "$OPATH/filter-sources/"
cp "$LIB/presets.tar" "$OPATH/"
tar -xf "$OPATH/presets.tar" -C "$OPATH"
chmod -R 777 "$OPATH/presets"

rm -f /tmp/camilladsp.log
apt-get install -y --no-install-recommends python3-venv drc

chmod +x "$LIB/startcgui.sh"
chown volumio "$LIB/startcgui.sh"
chgrp volumio "$LIB/startcgui.sh"

cat > /etc/systemd/system/fusiondsp.service <<'EOC'
[Unit]
Description=FusionDsp Daemon
After=syslog.target volumio.service
Wants=volumio.service

[Service]
Type=simple
ExecStartPre=/bin/sleep 5
ExecStart=/data/plugins/audio_interface/fusiondsp/startcgui.sh
Restart=always
RestartSec=2
SyslogIdentifier=volumio
User=volumio
Group=volumio

[Install]
WantedBy=multi-user.target
EOC

systemctl daemon-reload

cpu=$(uname -m)
case "$cpu" in
  armv7l|aarch64)
    wget -q 'https://github.com/HEnquist/camilladsp/releases/download/v4.1.3/camilladsp-linux-armv7.tar.gz' -O /tmp/camilladsp-armv7.tar.gz
    printf '%s  %s\n' 'dd1af57129e078383e2a1d5dc28cc13f3f02a78dce9247eb7d9232731b8f7609' /tmp/camilladsp-armv7.tar.gz | sha256sum -c -
    tar -xf /tmp/camilladsp-armv7.tar.gz -C /tmp
    mv /tmp/camilladsp "$LIB/camilladsp"
    cp "$LIB/c/hw_params_arm" "$LIB/hw_params"
    wget -q 'https://github.com/HEnquist/camillagui-backend/releases/download/v4.1.0/bundle_linux_armv7.tar.gz' -O /tmp/camillagui-armv7.tar.gz
    printf '%s  %s\n' '22b89033ebfe1e4d49afd80c0c745bb6bffec19bc2ac2a60279e565524d467d1' /tmp/camillagui-armv7.tar.gz | sha256sum -c -
    mkdir -p "$LIB/camillagui"
    tar -xf /tmp/camillagui-armv7.tar.gz -C "$LIB/camillagui"
    ;;
  x86_64)
    wget -q 'https://github.com/HEnquist/camilladsp/releases/download/v4.1.3/camilladsp-linux-amd64.tar.gz' -O /tmp/camilladsp-amd64.tar.gz
    printf '%s  %s\n' '55f5ec2ed80fcc79a543672f9f89ace4557d290d80584ef31ee0442111bd0b11' /tmp/camilladsp-amd64.tar.gz | sha256sum -c -
    tar -xf /tmp/camilladsp-amd64.tar.gz -C /tmp
    mv /tmp/camilladsp "$LIB/camilladsp"
    cp "$LIB/c/hw_params_amd64" "$LIB/hw_params"
    wget -q 'https://github.com/HEnquist/camillagui-backend/releases/download/v4.1.0/bundle_linux_amd64.tar.gz' -O /tmp/camillagui-amd64.tar.gz
    printf '%s  %s\n' '86fd3cde575038f312ede7bad0910dc5e46b974cafc048c26115ec3cb9f54792' /tmp/camillagui-amd64.tar.gz | sha256sum -c -
    mkdir -p "$LIB/camillagui"
    tar -xf /tmp/camillagui-amd64.tar.gz -C "$LIB/camillagui"
    ;;
  *)
    echo "Unsupported CPU architecture: $cpu" >&2
    exit 1
    ;;
esac

chown -R volumio "$LIB/camillagui"
chgrp -R volumio "$LIB/camillagui"
chmod +x "$LIB/camilladsp"
chown volumio "$LIB/camilladsp"
chgrp volumio "$LIB/camilladsp"
chmod +x "$LIB/hw_params"
cp -r "$LIB/config" "$LIB/camillagui/camillagui_backend/_internal/"

echo "plugininstallend"
