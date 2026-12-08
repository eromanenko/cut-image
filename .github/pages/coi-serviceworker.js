/*! coi-serviceworker - enables Cross-Origin Isolation on static hosts (GitHub Pages) */
if (typeof window === "undefined") {
    self.addEventListener("install", () => self.skipWaiting());

    self.addEventListener("activate", (event) => {
        event.waitUntil(self.clients.claim());
    });

    self.addEventListener("fetch", (event) => {
        const request = event.request;
        if (request.cache === "only-if-cached" && request.mode !== "same-origin") {
            return;
        }

        const url = new URL(request.url);
        if (url.origin !== self.location.origin) {
            return;
        }

        event.respondWith(
            fetch(request).then((response) => {
                if (
                    response.status === 0 ||
                    response.status === 204 ||
                    response.status === 206 ||
                    response.status === 304
                ) {
                    return response;
                }

                const newHeaders = new Headers(response.headers);
                newHeaders.set("Cross-Origin-Opener-Policy", "same-origin");
                newHeaders.set("Cross-Origin-Embedder-Policy", "credentialless");

                return new Response(response.body, {
                    status: response.status,
                    statusText: response.statusText,
                    headers: newHeaders,
                });
            })
        );
    });
} else {
    (() => {
        const RELOAD_KEY = "coiReloadedBySelf";

        function getReloadedFlag() {
            try {
                return window.sessionStorage.getItem(RELOAD_KEY) === "true";
            } catch {
                // Skip reloading if sessionStorage is blocked to avoid a reload loop
                return true;
            }
        }

        function setReloadedFlag() {
            try {
                window.sessionStorage.setItem(RELOAD_KEY, "true");
            } catch {
                // Ignore storage errors
            }
        }

        function clearReloadedFlag() {
            try {
                window.sessionStorage.removeItem(RELOAD_KEY);
            } catch {
                // Ignore storage errors
            }
        }

        if (window.crossOriginIsolated) {
            clearReloadedFlag();
            return;
        }

        if (!window.isSecureContext || !("serviceWorker" in navigator)) {
            return;
        }

        const scriptUrl =
            (document.currentScript && document.currentScript.src) ||
            "./coi-serviceworker.js";

        function reloadOnce() {
            if (!window.crossOriginIsolated && !getReloadedFlag()) {
                setReloadedFlag();
                window.location.reload();
            }
        }

        navigator.serviceWorker.addEventListener("controllerchange", reloadOnce);

        navigator.serviceWorker
            .register(scriptUrl)
            .then((registration) => {
                if (registration.active && !navigator.serviceWorker.controller) {
                    reloadOnce();
                }
            })
            .catch((err) => {
                console.warn("[coi-serviceworker] Registration failed:", err);
            });
    })();
}
