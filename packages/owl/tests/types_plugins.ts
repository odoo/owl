// Compile-time checks for plugin interfaces (npm run test:types).
import {
  App,
  Plugin,
  PluginConstructor,
  PluginInstance,
  PluginProvider,
  providePlugins,
  Resource,
  t,
  usePlugin,
} from "../src";

const Storage = Plugin.interface("Storage", {
  read: t.function([t.string()], t.promise(t.string())),
  save: t.function([t.string(), t.string()], t.promise()),
});
class Files extends Plugin {
  async read(name: string) {
    return name;
  }
  async save(name: string, value: string) {}
  clear() {}
}
const files = usePlugin(Storage);
files.read("path").then((value) => value.toUpperCase());
// @ts-expect-error wrong parameter
files.read(42);
// @ts-expect-error wrong return type
files.read("path").then((value) => value.toFixed());
// @ts-expect-error the implementation's other methods are private to it
files.clear();
usePlugin(Files).clear();
new App({ plugins: [Storage.provide(Files)] });

interface Reader {
  read(name: string): Promise<string>;
}
const Reader = Plugin.interface<Reader>("Reader");
const reader: PluginInstance<typeof Reader> = usePlugin(Reader);
reader.read("path");

class ReadOnly extends Plugin {
  async read(name: string) {
    return name;
  }
}
class SyncReader extends Plugin {
  read(name: string) {
    return name;
  }
}
class ScopedReader extends Plugin {
  static scoped() {
    return new ReadOnly();
  }
}
class HiddenReader extends Files {
  static scoped() {
    return {};
  }
}

Reader.provide(ReadOnly);
Reader.provide(ScopedReader);
// @ts-expect-error missing save
Storage.provide(ReadOnly);
// @ts-expect-error wrong return type
Reader.provide(SyncReader);
// @ts-expect-error the scoped view omits read
Reader.provide(HiddenReader);
// @ts-expect-error an interface needs an implementation
providePlugins([Storage]);

const Untyped = Plugin.interface("Untyped");
usePlugin(Untyped).anything();
providePlugins(new Resource<PluginProvider>().add(Untyped.provide(Files)));
providePlugins(new Resource<PluginConstructor>().add(Files));
