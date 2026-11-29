pages_host := "ct-songeditor.pages.dev"
pages_port := "8788"

pages:
    NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-/etc/ssl/certs/ca-certificates.crt}" npm run pages:dev -- --ip 127.0.0.1 --port {{pages_port}} --binding "EDITOR_ORIGIN=https://{{pages_host}}"

brave:
    "${BRAVE_BIN:-brave}" --user-data-dir="{{justfile_directory()}}/.wrangler/brave-profile" --host-rules="MAP {{pages_host}} 127.0.0.1" --new-window "https://{{pages_host}}/"
