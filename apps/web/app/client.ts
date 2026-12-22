export function apiFetch(path: string, init: RequestInit = {}) {
	const headers = new Headers(init.headers);
	headers.set(
		"x-vayal-version",
		process.env.NEXT_PUBLIC_WEB_VERSION || "1.0.0",
	);
	return fetch(path, { ...init, headers });
}
