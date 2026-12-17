DOCKER_IMG = astrotuxa
APP_VERSION = $(shell git describe --tags 2> /dev/null || printf 0.0.0)+$(shell date +%Y%m%d)
VERSION := latest
PUBLIC_IMG = ryukinix/$(DOCKER_IMG):$(VERSION)
PORT ?= 8764

.PHONY: version install-deps lint check build dev server docker-build docker-run docker-shell docker-publish publish deploy android-sync android-apk android-aab

version:
	@echo $(APP_VERSION)

install-deps:
	npm ci

lint:
	npm run typecheck

check:
	npm test

build:
	npm run build

dev:
	npm run dev

server: build
	PORT=$(PORT) npm start

docker-build:
	docker build --build-arg APP_VERSION=$(APP_VERSION) -t $(DOCKER_IMG) .

docker-shell: docker-build
	docker run --rm -it --entrypoint=/bin/sh $(DOCKER_IMG)

docker-run: docker-build
	docker run --rm -it -p $(PORT):8764 $(DOCKER_IMG)

docker-publish: docker-build
	docker tag $(DOCKER_IMG) $(PUBLIC_IMG)
	docker push $(PUBLIC_IMG)

publish: docker-publish

deploy: docker-publish
	ssh starfox -t deploy apply $(DOCKER_IMG)

android-sync:
	VITE_WS_URL=wss://astrotuxa.manoel.dev/ws VITE_PUBLIC_URL=https://astrotuxa.manoel.dev npm run build
	npx cap sync android

android-apk: android-sync
	DOCKER_BUILDKIT=1 docker build -f Dockerfile.android --target apk-out --output type=local,dest=. .

android-aab: android-sync
	DOCKER_BUILDKIT=1 docker build -f Dockerfile.android --target aab-out --output type=local,dest=. .
