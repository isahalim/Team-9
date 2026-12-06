// The tests run in Node, but the app is typed for the browser and Node's own types are not installed.
// This is the one Node call a test needs: reading the stylesheet as text (the test runner stubs CSS imports out).
declare module 'node:fs' {
  export function readFileSync(path: URL | string, encoding: 'utf8'): string;
}
