import { useProps, t } from "@odoo/owl";

export class ProductCard {
    static template = "example.ProductCard";

    props = useProps({
        name: t.string(),
        price: t.number(),
        image: t.string().optional(),
    });
}
