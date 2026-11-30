/**
 * JSON payloads for raw SQL (bulk inserts through jsonb_to_recordset and the like).
 *
 * Never bind a JSON string to a `$n::jsonb` placeholder: postgres.js sees a jsonb
 * parameter and serialises the value itself, so an already stringified array
 * arrives as a jsonb *string* ("cannot call jsonb_to_recordset on a non-array").
 * PGlite passes strings through, which hid the problem in tests.
 *
 * Binding the text and casting in SQL (`$n::text::jsonb`) makes the parameter a
 * plain text for every driver. Use the two helpers together:
 *
 *   exec(`SELECT * FROM jsonb_to_recordset(${jsonArg(1)}) AS x(id uuid)`, [jsonParam(rows)])
 */

/** Placeholder for a JSON parameter, to be paired with `jsonParam`. */
export const jsonArg = (position: number) => `$${position}::text::jsonb`;

/** Value for a `jsonArg` placeholder. */
export const jsonParam = (value: unknown): string => JSON.stringify(value);
