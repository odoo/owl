import { use } from "@odoo/owl";
import { MenuPlugin } from "./menu_plugin";

export class Navbar {
    static template = "demo.Navbar";
    menuPlugin = use(MenuPlugin);
}
