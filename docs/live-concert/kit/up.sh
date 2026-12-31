# sh up.sh <file> <dir> <prefix> <mime>
F=$1;X=${F##*.};H=$(shasum $F|cut -c1-24);Z=$(stat -f%z $F);N=$3-$H.$X
"$(dirname "$0")/vm.sh" "set -e; cat > ~/live-concert/l23/$N; sha1sum ~/live-concert/l23/$N | cut -c1-24; cd ~/live-concert/l23; sudo node up2.mjs \$PWD/$N $2/$N $4 2>/dev/null; curl -sI \"https://cdn.cssstudio.app/$2/$N?r=\$RANDOM\" | grep -iE '^HTTP|content-length'" < $F; echo want $H $Z "https://cdn.cssstudio.app/$2/$N"
