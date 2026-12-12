import { invokeEvent, OwlError, setCurrentEvent } from "@odoo/owl-core";

// A slot retains the caller's expressions but belongs to its insertion site.
export const eventHost = Symbol("event host");

export const mainEventHandler = (data: any, ev: Event, currentTarget?: EventTarget | null) => {
  if (typeof data === "function") {
    data(ev);
    return false;
  }
  // lets `useListener` skip an event older than the listener
  setCurrentEvent(ev);
  // The compiler stores modifiers before the handler and its context.
  let stopped = false;
  let i = 0;
  while (typeof data[i] === "string") {
    switch (data[i++]) {
      case "self":
        if (ev.target !== currentTarget) return stopped;
        break;
      case "prevent":
        ev.preventDefault();
        break;
      case "stop":
        ev.stopPropagation();
        stopped = true;
        break;
    }
  }
  // An empty handler leaves a hole. An explicitly falsy value is an error.
  if (Object.hasOwn(data, i)) {
    const handler = data[i];
    const ctx = data[i + 1];
    const node = ctx?.[eventHost] ?? ctx?.__owl__;
    if (!node || node.mounted) {
      invokeEvent(node, () => {
        if (typeof handler !== "function") {
          throw new OwlError(`Invalid handler (expected a function, received: '${handler}')`);
        }
        return handler(ctx, ev);
      });
    }
  }
  return stopped;
};
