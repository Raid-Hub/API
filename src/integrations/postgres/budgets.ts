/** Statement timeout, in milliseconds, for the heaviest read endpoints. */
export const QueryBudgetMs = {
    playerSearch: 5_000,
    leaderboard: 10_000
} as const
