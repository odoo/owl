import { filterOutModifiersFromData } from "./blockdom/config";
import { invokeEvent, OwlError, setCurrentEvent, STATUS } from "@odoo/owl-core";

// A slot retains the caller's expressions but belongs to its insertion site.
export const eventHost = Symbol("event host");

export const mainEventHandler = (data: any, ev: Event, currentTarget?: EventTarget | null) => {
  // lets `useListener` skip an event older than the listener
  setCurrentEvent(ev);
  const { data: _data, modifiers } = filterOutModifiersFromData(data);
  data = _data;
  let stopped = false;
  if (modifiers.length) {
    let selfMode = false;
    const isSelf = ev.target === currentTarget;
    for (const mod of modifiers) {
      switch (mod) {
        case "self":
          selfMode = true;
          if (isSelf) {
            continue;
          } else {
            return stopped;
          }
        case "prevent":
          if ((selfMode && isSelf) || !selfMode) ev.preventDefault();
          continue;
        case "stop":
          if ((selfMode && isSelf) || !selfMode) ev.stopPropagation();
          stopped = true;
          continue;
      }
    }
  }
  // If handler is empty, the array slot 0 will also be empty, and data will not have the property 0
  // We check this rather than data[0] being truthy (or typeof function) so that it crashes
  // as expected when there is a handler expression that evaluates to a falsy value
  if (Object.hasOwnProperty.call(data, 0)) {
    const [handler, ctx] = data;
    const node = ctx?.[eventHost] ?? ctx?.__owl__;
    if (!node || node.status === STATUS.MOUNTED) {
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
