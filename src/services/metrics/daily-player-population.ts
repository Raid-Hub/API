import { getClickhouseClient } from "@/integrations/clickhouse/client"
import { PopulationByRaidMetric } from "@/schema/components/Metrics"

export const getDailyPlayerPopulation = async () => {
    const results = await getClickhouseClient().query({
        format: "JSON",
        query: `WITH aggregated AS (
                    SELECT 
                        hour, 
                        activity_id, 
                        SUM(player_count)::UInt32 AS total_player_count
                    FROM player_population_by_hour_live
                    WHERE hour BETWEEN toStartOfHour(now() - INTERVAL 1 DAY) AND toStartOfHour(now())
                    GROUP BY hour, activity_id
                )
                SELECT
                    hour,
                    mapFromArrays(groupArray(activity_id), groupArray(total_player_count)) AS population
                FROM aggregated
                GROUP BY hour
                ORDER BY hour DESC;
`
    })

    return await results
        .json<{
            hour: string
            population: PopulationByRaidMetric
        }>()
        .then(response =>
            response.data.map(item => ({
                hour: new Date(item.hour),
                population: item.population
            }))
        )
}
