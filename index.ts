import app from "./index.html";

// Web Bluetooth and the camera need a secure context; http://localhost counts as one.
const server = Bun.serve({
  hostname: "localhost",
  port: 3000,
  routes: { "/": app },
  // No hot reload: a page refresh would drop the Bluetooth connection.
  development: { hmr: false },
});

console.log(`Christmas tree: ${server.url}`);
