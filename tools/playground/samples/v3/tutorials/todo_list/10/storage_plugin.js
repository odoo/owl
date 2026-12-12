export class StoragePlugin {
    save(key, data) {
        localStorage.setItem(key, data);
    }

    load(key) {
        return localStorage.getItem(key);
    }
}
