function makeDrsHistory() {
  const capacity = 100;
  const summaryStore = 'summaries';
  const traceStore = 'traces';
  let connection;

  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('openscale-drs-history', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(summaryStore, { keyPath: 'key', autoIncrement: true })
            .createIndex('traceId', 'traceId', { unique: true });
          request.result.createObjectStore(traceStore);
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            connection = undefined;
          };
          resolve(db);
        };
        request.onerror = () => reject(request.error);
      }).catch(error => {
        connection = undefined;
        throw error;
      });
    }
    return connection;
  }

  async function readFrom(storeName, select) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const request = select(db.transaction(storeName).objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function writeTo(stores, apply) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(stores, 'readwrite');
      let result;
      transaction.onabort = () => reject(transaction.error ?? new Error('Shot history write failed'));
      transaction.oncomplete = () => resolve(result);
      apply(transaction, value => { result = value; }, error => {
        transaction.abort();
        reject(error);
      });
    });
  }

  function shotName(value) {
    const name = typeof value === 'string' ? value.trim() : null;
    if (name === null || name.length > 60) throw new Error('Invalid shot name');
    return name;
  }

  function trim(summaries, traces) {
    const count = summaries.count();
    count.onsuccess = () => {
      let excess = count.result - capacity;
      if (excess <= 0) return;
      const oldest = summaries.openKeyCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result;
        if (!cursor) return;
        summaries.delete(cursor.primaryKey);
        traces.delete(cursor.primaryKey);
        if (--excess > 0) cursor.continue();
      };
    };
  }

  async function save(shot, traceId, name = '', recipeId) {
    if (typeof traceId !== 'string' || !traceId || traceId.length > 128) {
      throw new Error('Invalid shot trace ID');
    }
    if (!shot?.result || !shot.samples?.length) {
      throw new Error('Only completed shot traces can be saved');
    }
    const summary = {
      traceId,
      name: shotName(name),
      ...(recipeId !== undefined && { recipeId }),
      savedAt: Date.now(),
      mode: shot.mode,
      weight: shot.result.weight_g,
      duration: shot.result.timer_seconds,
      precision: shot.precision,
      partial: Boolean(shot.partial),
    };
    return writeTo([summaryStore, traceStore], (transaction, setResult, abort) => {
      const summaries = transaction.objectStore(summaryStore);
      const traces = transaction.objectStore(traceStore);
      const existing = summaries.index('traceId').get(traceId);
      existing.onsuccess = () => {
        if (existing.result) {
          setResult(existing.result);
          return;
        }
        const record = summaries.add(summary);
        record.onsuccess = () => {
          try {
            traces.add(shot, record.result);
          } catch (error) {
            abort(error);
            return;
          }
          setResult({ ...summary, key: record.result });
          trim(summaries, traces);
        };
      };
    });
  }

  async function rename(key, value) {
    const name = shotName(value);
    return writeTo(summaryStore, (transaction, setResult) => {
      const store = transaction.objectStore(summaryStore);
      const request = store.get(key);
      request.onsuccess = () => {
        if (!request.result) return;
        const summary = { ...request.result, name };
        store.put(summary);
        setResult(summary);
      };
    });
  }

  async function remove(key) {
    if (!Number.isSafeInteger(key) || key < 1) throw new TypeError('Invalid shot key');
    return writeTo([summaryStore, traceStore], (transaction, setResult) => {
      const summaries = transaction.objectStore(summaryStore);
      const request = summaries.getKey(key);
      request.onsuccess = () => {
        if (request.result === undefined) {
          setResult(false);
          return;
        }
        summaries.delete(key);
        transaction.objectStore(traceStore).delete(key);
        setResult(true);
      };
    });
  }

  return {
    save,
    rename,
    remove,
    find(traceId) {
      return readFrom(summaryStore, store => store.index('traceId').get(traceId));
    },
    async list() {
      const entries = await readFrom(summaryStore, store => store.getAll());
      return entries.map((_, index) => entries.at(-1 - index));
    },
    read(key) {
      return readFrom(traceStore, store => store.get(key));
    },
  };
}
