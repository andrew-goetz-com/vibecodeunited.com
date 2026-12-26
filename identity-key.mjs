export function createIdentityKeyFlow({lookup, onSelect, onCode, onError}) {
  let generation = 0;

  async function resolve(key, selecting) {
    const current = ++generation;
    if (selecting) onSelect(key);
    try {
      const {code} = await lookup(key);
      if (current === generation) onCode(code);
    } catch (error) {
      if (current === generation) {
        onCode('unavailable');
        onError(error, selecting);
      }
    }
  }

  return {
    show: key => resolve(key, false),
    use: key => resolve(key, true)
  };
}
