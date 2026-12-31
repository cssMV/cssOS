#!/bin/sh
exec ssh -o ConnectTimeout=20 -o ProxyCommand="/bin/sh -c 'eval \"\${SRT_SSH_PROXY_COMMAND}\"' sh '%h' %p" api-vm "$@"
