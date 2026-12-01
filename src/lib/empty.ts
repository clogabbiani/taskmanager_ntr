/**
 * One shared empty list for query results that have not arrived yet.
 *
 * `const { data = [] } = useQuery(...)` builds a new array on every render
 * while the query is loading. Anything keyed on its identity then changes at
 * each render: memos are recomputed, effects fire again and, in the issue
 * table, TanStack Table queues a state reset that renders again, for ever.
 * Use `const { data = EMPTY } = useQuery(...)` instead.
 */
export const EMPTY: never[] = Object.freeze([]) as unknown as never[];
