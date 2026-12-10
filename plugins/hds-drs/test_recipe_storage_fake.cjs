function makeRecipeDatabase() {
  let recipes;
  let writes = 0;
  let previous = Promise.resolve();
  const db = {
    transaction() {
      const request = {};
      let updated;
      let aborted = false;
      const transaction = {
        objectStore: () => ({ get: () => request, put(next) { updated = structuredClone(next); } }),
        abort() { aborted = true; },
      };
      previous = previous.then(() => {
        request.result = structuredClone(recipes);
        request.onsuccess();
        if (aborted) {
          transaction.onabort();
          return;
        }
        if (updated) {
          recipes = updated;
          ++writes;
        }
        transaction.oncomplete();
      });
      return transaction;
    },
  };
  return {
    get recipes() { return structuredClone(recipes); },
    get writes() { return writes; },
    open() {
      const request = { result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}

module.exports = { makeRecipeDatabase };
