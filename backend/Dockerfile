FROM golang:1.25 AS builder

WORKDIR /app

# Копируем весь исходный код (включая vendor)
COPY . .

# Собираем, используя vendor, без скачивания из сети
RUN CGO_ENABLED=0 GOOS=linux go build -mod=vendor -o main cmd/server/main.go

FROM scratch

WORKDIR /root/

COPY --from=builder /app/main .

EXPOSE 8080

CMD ["./main"]