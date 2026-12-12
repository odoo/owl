import { mount, Loading, computed, signal, xml } from "@odoo/owl";

// Reading the pending computed shows the fallback until the article arrives.

const DELAY_MS = 1000;
const fakeFetch = () =>
    new Promise((res) =>
        setTimeout(() => res(`fetched at ${new Date().toLocaleTimeString()}`), DELAY_MS)
    );

class Article {
    static template = xml`<article style="padding:8px;border:1px solid #ccc"><t t-out="this.body()"/></article>`;
    body = computed(fakeFetch);
}

class Root {
    static components = { Loading, Article };
    static template = xml`
        <button t-on-click="this.toggle">
          <t t-if="this.visible()">unmount</t>
          <t t-else="">mount</t>
        </button>
        <t t-if="this.visible()">
          <Loading>
            <t t-set-slot="fallback">⏳ loading...</t>
            <Article/>
          </Loading>
        </t>`;

    visible = signal(false);

    toggle() {
        this.visible.set(!this.visible());
    }
}

mount(Root, document.body, { templates: TEMPLATES, dev: true });
