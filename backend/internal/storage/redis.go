package storage

import (
    "context"
    "fmt"

    "github.com/redis/go-redis/v9"
)

func NewRedisClient() (*redis.Client, error) {
    client := redis.NewClient(&redis.Options{
        Addr:     fmt.Sprintf("%s:%s", getEnv("REDIS_HOST", "localhost"), getEnv("REDIS_PORT", "6379")),
        Password: getEnv("REDIS_PASSWORD", ""),
        DB:       0,
    })

    ctx := context.Background()
    if err := client.Ping(ctx).Err(); err != nil {
        return nil, err
    }

    return client, nil
}