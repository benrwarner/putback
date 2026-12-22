---
title: Install
description: Run putback with Docker, Compose, Node, CasaOS or Kubernetes, and keep it updated.
---
putback is one program on one port (8480) with one data folder. It runs on a Raspberry Pi 4, an Apple silicon Mac, a mini PC or a server. You need one of Docker or Node 22.

## Docker

This is the shortest way.

```sh
docker run -d --name putback --restart unless-stopped -p 8480:8480 -v putback:/data ghcr.io/benrwarner/putback
```

Open `http://<this machine>:8480` in a browser. On the same computer that is [http://localhost:8480](http://localhost:8480). Then follow [First run](/first-run/).

Your inventory is kept in the Docker volume called `putback`.

## Docker Compose

Builds the image from the source code and keeps the data in `./data`.

```sh
git clone https://github.com/benrwarner/putback && cd putback
docker compose up -d --build
```

To set options, copy `.env.example` to `.env` and fill it in.

## Node, without Docker

```sh
git clone https://github.com/benrwarner/putback && cd putback
npm ci && npm run build && npm start
```

The data is kept in `./data`.

## CasaOS

In the App Store choose **Custom Install**, then **Import**, and paste [deploy/casaos/docker-compose.yml](https://github.com/benrwarner/putback/blob/main/deploy/casaos/docker-compose.yml).

## Kubernetes and k3s

The files in [deploy/k8s](https://github.com/benrwarner/putback/tree/main/deploy/k8s) work with k3s as they are.

```sh
kubectl apply -k deploy/k8s
kubectl -n putback create secret generic putback --from-literal=token="$(openssl rand -hex 32)"
kubectl -n putback rollout restart deploy/putback
```

The service listens on port 80 inside the cluster. Add your own ingress. Keep one replica, because one process owns the data.

## With Postgres and MinIO

To run a database and file storage alongside putback, fill in the passwords in `.env` and start this file:

```sh
cp .env.example .env
docker compose --env-file .env -f deploy/compose.postgres-minio.yaml up -d --build
```

You can also start small and [move your data later](/backup/#move-your-data) from the settings.

## Update

[Download a backup](/backup/) first.

| You installed with | Run |
|---|---|
| Docker | `docker pull ghcr.io/benrwarner/putback && docker rm -f putback`, then the `docker run` command above again |
| Compose | `git pull && docker compose up -d --build` |
| Node | `git pull && npm ci && npm run build`, then start it again |
| Kubernetes | `kubectl -n putback rollout restart deploy/putback` |

Removing the container does not remove the `putback` volume, so your parts stay.

## Before you open it to the internet

Set an access token first. See [Token and remote access](/remote-access/).
