function createEventBus() {
  const map = new Map();
  return {
    on(event, handler) {
      if (!map.has(event)) map.set(event, []);
      map.get(event).push(handler);
      return () => this.off(event, handler);
    },
    off(event, handler) {
      const list = map.get(event);
      if (list) {
        const i = list.indexOf(handler);
        if (i >= 0) list.splice(i, 1);
      }
    },
    emit(event, data) {
      const list = map.get(event);
      if (list) {
        for (let i = 0; i < list.length; i++) {
          try {
            list[i](data);
          } catch (err) {
            console.error(`[events] handler for "${event}" threw`, err);
          }
        }
      }
    }
  };
}

export { createEventBus };
