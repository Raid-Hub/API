/** Statement timeout, in milliseconds, for the heaviest read endpoints. */
export const QueryBudgetMs = {
    playerSearch: 20_000,
    leaderboard: 10_000
} as const
