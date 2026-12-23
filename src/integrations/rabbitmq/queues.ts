import { RabbitConnection } from "./connection"
import { RabbitQueue } from "./queue"

const rabbitmq = new RabbitConnection({
    user: process.env.RABBITMQ_USER ?? "guest",
    password: process.env.RABBITMQ_PASSWORD ?? "guest",
    host: process.env.RABBITMQ_HOST,
    port: process.env.RABBITMQ_PORT ?? 5672
})

export const playersQueue = new RabbitQueue<bigint>({
    queueName: "player_crawl",
    connection: rabbitmq,
    dedupeWindowMs: 10 * 60 * 1000
})

export const clanQueue = new RabbitQueue<bigint>({
    queueName: "clan_crawl",
    connection: rabbitmq,
    dedupeWindowMs: 10 * 60 * 1000
})

export const instanceCharacterQueue = new RabbitQueue<{
    instanceId: bigint
    membershipId: bigint
    characterId: bigint
}>({
    queueName: "character_fill",
    connection: rabbitmq
})
