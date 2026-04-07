export function connect(name, events) {
  const socket = window.io({ auth: { name } });
  socket.on("init", data => events.init(data));
  socket.on("state", state => events.state(state));
  return { send: input => socket.emit("input", input) };
}
