/** Names nobody else can register: IP addresses, single words, home-network suffixes and Tailscale. */
export function homeHost(host: string) {
  const name = host.replace(/:\d+$/, '').toLowerCase();
  return /^\[.*\]$/.test(name) || /^\d+(\.\d+){3}$/.test(name) || !name.includes('.') || /\.(local|lan|home|internal|localhost|localdomain|test|home\.arpa|ts\.net|svc|cluster\.local)$/.test(name);
}
