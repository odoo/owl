import { ComponentNode, getComponentScope } from "./component_node";

// -----------------------------------------------------------------------------
//  Component Class
// -----------------------------------------------------------------------------

interface StaticComponentProperties {
  template?: string;
  components?: { [componentName: string]: ComponentConstructor };
}

export interface ComponentConstructor extends StaticComponentProperties {
  new (): object;
}

/** Compatibility for Owl 3 components. Plain classes need no base class. */
export class Component {
  static template: string = "";

  __owl__: ComponentNode;

  constructor(node: ComponentNode = getComponentScope()) {
    this.__owl__ = node;
  }

  setup() {}
}
