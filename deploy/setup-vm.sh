#!/usr/bin/env bash
# One-time setup of the public demo on a fresh Ubuntu (22.04/24.04) or Oracle Linux VM.
#   curl -fsSL https://raw.githubusercontent.com/manikantavarikuppala-job/parikshahub/main/deploy/setup-vm.sh | bash
# Then open http://<server ip>/ . Re-running it updates the code and restarts.
set -euo pipefail

REPO=https://github.com/manikantavarikuppala-job/parikshahub.git
DIR="$HOME/parikshahub"

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

if [ -d "$DIR/.git" ]; then git -C "$DIR" pull --ff-only; else git clone "$REPO" "$DIR"; fi
cd "$DIR"

# Public address and fresh secrets, generated once and kept in .env (never committed).
if [ ! -f .env ]; then
  IP=$(curl -fsSL https://api.ipify.org || hostname -I | awk '{print $1}')
  rand() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }
  cat > .env <<EOF
PUBLIC_BASE_URL=http://$IP
GATEWAY_SIM_PUBLIC_URL=http://$IP:4100
INTERNAL_TOKEN=$(rand)
JWT_SECRET=$(rand)
OTP_PEPPER=$(rand)
DEMO_STAFF_PASSWORD=Demo@12345
EOF
  echo "Wrote .env for $IP"
fi

sudo docker compose -f docker-compose.yml -f docker-compose.deploy.yml up -d --build --wait
echo "Up: $(grep PUBLIC_BASE_URL .env | cut -d= -f2)"
