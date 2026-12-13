#!/bin/sh
# Builds a Debian package of dFox from the tarball made by `./mach package`.
#
# usage: scripts/package-dfox-deb.sh [VERSION] [TARBALL] [OUTPUT_DIR]
set -eu

topsrcdir=$(cd "$(dirname "$0")/.." && pwd)
version="${1:-1.0.0}"
tarball="${2:-$(ls "$topsrcdir"/obj-*/dist/waterfox-*.linux-x86_64.tar.xz | head -n 1)}"
outdir="${3:-$(dirname "$tarball")}"
gecko_version=$(cat "$topsrcdir/browser/config/version.txt")

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root="$work/root"
appdir="$root/usr/lib/dfox"

mkdir -p "$appdir" "$root/usr/bin" "$root/usr/share/applications" \
    "$root/usr/share/doc/dfox" "$root/DEBIAN"
tar -xJf "$tarball" -C "$appdir" --strip-components=1

cat > "$root/usr/bin/dfox" <<'EOF'
#!/bin/sh
# dFox keeps its own profile, separate from any Waterfox or Firefox install.
data="${XDG_DATA_HOME:-$HOME/.local/share}/dfox"
mkdir -p "$data/profile"
exec /usr/lib/dfox/waterfox --profile "$data/profile" --name dfox --class dfox "$@"
EOF
chmod 755 "$root/usr/bin/dfox"

cat > "$root/usr/share/applications/dfox.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=dFox
GenericName=Site Viewer
Comment=View up to 10 chosen websites without a full web browser
Exec=dfox %u
Icon=dfox
Terminal=false
Categories=Network;WebBrowser;
MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;
StartupWMClass=dfox
StartupNotify=true
EOF

for size in 16 22 24 32 48 64 128 256; do
    icon="$appdir/browser/chrome/icons/default/default$size.png"
    if [ -f "$icon" ]; then
        dir="$root/usr/share/icons/hicolor/${size}x${size}/apps"
        mkdir -p "$dir"
        cp "$icon" "$dir/dfox.png"
    fi
done

cat > "$root/usr/share/doc/dfox/copyright" <<EOF
dFox is built from the Waterfox source code ($gecko_version), which is
licensed under the Mozilla Public License 2.0 and other licenses listed in
/usr/lib/dfox/ and at https://www.mozilla.org/MPL/2.0/.
EOF

# The binaries are built against an old sysroot (glibc 2.17, GCC 4.8 runtime),
# so the version floors come from that, not from the build machine. Library
# packages renamed for 64-bit time (Debian 13, Ubuntu 24.04) are accepted
# under either name, and NSS/NSPR are left out because dFox bundles them.
base_depends="libc6 (>= 2.17), libstdc++6 (>= 4.8), libgcc-s1 | libgcc1"
libs="libgtk-3-0t64 libasound2t64 libdbus-1-3 libx11-xcb1 libxtst6"
if command -v dpkg-shlibdeps >/dev/null 2>&1; then
    mkdir -p "$work/shlibs/debian"
    printf 'Source: dfox\n\nPackage: dfox\nArchitecture: amd64\n' > "$work/shlibs/debian/control"
    binaries=$(find "$appdir" -maxdepth 1 -type f \( -name '*.so' -o -name waterfox-bin \))
    computed=$(cd "$work/shlibs" && dpkg-shlibdeps -O --ignore-missing-info \
        -l"$appdir" $binaries 2>/dev/null | sed -n 's/^shlibs:Depends=//p') || computed=
    if [ -n "$computed" ]; then
        libs="$libs $(printf '%s\n' "$computed" | tr ',|' '\n\n' | sed 's/(.*//; s/ //g')"
    fi
fi
depends="$base_depends"
for name in $(printf '%s\n' $libs | sort -u); do
    case "$name" in
        ""|libc6|libstdc++6|libgcc-s1|libgcc1|libnspr4|libnss3) continue ;;
        *t64) depends="$depends, ${name%t64} | $name" ;;
        *)
            if ! printf '%s\n' $libs | grep -qx "${name}t64"; then
                depends="$depends, $name"
            fi
            ;;
    esac
done

installed_size=$(du -sk "$root/usr" | cut -f1)
cat > "$root/DEBIAN/control" <<EOF
Package: dfox
Version: $version
Architecture: amd64
Maintainer: Doggydoggywhatnow <Doggydoggywhatnow@users.noreply.github.com>
Installed-Size: $installed_size
Depends: $depends
Section: web
Priority: optional
Homepage: https://github.com/Doggydoggywhatnow/dFox
Description: View up to 10 chosen websites without a full web browser
 dFox is Waterfox ($gecko_version) with the regular browser interface
 replaced by a home screen of up to ten sites. Links you click stay on
 those sites; there is no address bar, search or tab strip.
EOF

mkdir -p "$outdir"
deb="$outdir/dfox_${version}_amd64.deb"
dpkg-deb --root-owner-group -Zxz --build "$root" "$deb" >/dev/null
echo "$deb"
