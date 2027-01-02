// Preloaded into the app under test: sends GitHub traffic to the stand-in server.
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const target = url.replace(/^https:\/\/(api\.)?github\.com/, "http://127.0.0.1:4010/github");
  return real(target === url ? input : target, init);
};
