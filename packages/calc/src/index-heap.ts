/** Numbers to take smallest first. */
export type IndexHeap = {
  push(i: number): void;
  /** The smallest number, taken out; undefined when there is none. */
  pop(): number | undefined;
};

export function createIndexHeap(): IndexHeap {
  const heap: number[] = [];
  return {
    push: i => {
      heap.push(i);
      for (let k = heap.length - 1; k > 0;) {
        const parent = (k - 1) >> 1;
        const up = heap[parent]!;
        if (up <= i) break;
        heap[k] = up;
        heap[parent] = i;
        k = parent;
      }
    },
    pop: () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last!;
        for (let k = 0; ;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l]! < heap[m]!) m = l;
          if (r < heap.length && heap[r]! < heap[m]!) m = r;
          if (m === k) break;
          const down = heap[m]!;
          heap[m] = heap[k]!;
          heap[k] = down;
          k = m;
        }
      }
      return top;
    },
  };
}
