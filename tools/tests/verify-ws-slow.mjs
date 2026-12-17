#!/usr/bin/env node
// Unit-level verification for slow WebSocket client handling in wsSend.
import assert from "node:assert/strict";
import { wsSend, WS_MAX_BUFFERED_BYTES } from "../../server/lib/util.mjs";

console.log("WS_MAX_BUFFERED_BYTES =", WS_MAX_BUFFERED_BYTES);

// Normal client: message is sent, no close/terminate.
{
  const sent = [];
  let terminated = false;
  const ws = {
    readyState: 1,
    bufferedAmount: 1024,
    send: (data) => sent.push(data),
    terminate: () => { terminated = true; },
    close: () => { terminated = true; },
  };
  const ok = wsSend(ws, { type: "patch", version: 1 });
  assert.equal(ok, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(sent[0]), { type: "patch", version: 1 });
  assert.equal(terminated, false);
}

// Slow client: above threshold → terminate, no send.
{
  const sent = [];
  let terminated = false;
  let closed = false;
  const ws = {
    readyState: 1,
    bufferedAmount: WS_MAX_BUFFERED_BYTES + 1,
    send: (data) => sent.push(data),
    terminate: () => { terminated = true; },
    close: () => { closed = true; },
  };
  const ok = wsSend(ws, { type: "patch", version: 2 });
  assert.equal(ok, false);
  assert.equal(sent.length, 0);
  assert.equal(terminated, true);
  assert.equal(closed, false);
}

// Slow client without terminate fallback uses close(1013, "slow client").
{
  const calls = [];
  const ws = {
    readyState: 1,
    bufferedAmount: WS_MAX_BUFFERED_BYTES * 2,
    send: () => { throw new Error("should not send"); },
    close: (...args) => calls.push(args),
  };
  const ok = wsSend(ws, { type: "patch" });
  assert.equal(ok, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 1013);
}

// Closed socket: returns false without send/terminate.
{
  const ws = {
    readyState: 3,
    bufferedAmount: 0,
    send: () => { throw new Error("should not send"); },
    terminate: () => { throw new Error("should not terminate"); },
  };
  assert.equal(wsSend(ws, { type: "pong" }), false);
}

// Throw inside send is swallowed and reported as false.
{
  const ws = { readyState: 1, bufferedAmount: 0, send: () => { throw new Error("EPIPE"); } };
  assert.equal(wsSend(ws, { type: "pong" }), false);
}

console.log("all slow-WS unit checks passed");
