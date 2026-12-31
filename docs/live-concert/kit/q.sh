#!/bin/sh
# read SQL on stdin
exec "$(dirname "$0")/vm.sh" 'U=$(sudo -n grep -E "^DATABASE_URL=" /etc/cssos.env | cut -d= -f2- | tr -d "\"'"'"'"); psql "$U" -X -v ON_ERROR_STOP=1 -P pager=off'
