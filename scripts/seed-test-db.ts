// Prints SQL that loads the definitions seed file into the definitions schema.
// Usage: bun scripts/seed-test-db.ts <seed.json> | psql ...
type SeedFile = { steps: { step: number; tables: Record<string, Record<string, unknown>[]> }[] }

const seed: SeedFile = await Bun.file(process.argv[2]).json()

const statements = seed.steps
    .toSorted((a, b) => a.step - b.step)
    .flatMap(({ tables }) =>
        Object.entries(tables).flatMap(([table, rows]) =>
            rows.map(row => {
                const columns = Object.keys(row)
                    .map(column => `"${column}"`)
                    .join(", ")
                const json = JSON.stringify(row).replaceAll("$seed$", "")
                return (
                    `INSERT INTO definitions."${table}" (${columns}) ` +
                    `SELECT ${columns} FROM jsonb_populate_record(null::definitions."${table}", $seed$${json}$seed$::jsonb) ` +
                    `ON CONFLICT DO NOTHING;`
                )
            })
        )
    )

console.log(statements.join("\n"))

export {}
