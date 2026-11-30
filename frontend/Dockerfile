FROM node:18-alpine AS builder

ARG REACT_APP_API_URL
ARG REACT_APP_WS_URL

ENV REACT_APP_API_URL=$REACT_APP_API_URL
ENV REACT_APP_WS_URL=$REACT_APP_WS_URL

WORKDIR /app

# 1. Отключаем SSL для npm и используем HTTP-зеркало (быстрее и без сертификатов)
RUN npm config set strict-ssl false
RUN npm config set registry http://registry.npmmirror.com

# 2. Дополнительная защита: переменная окружения на всякий случай
ENV NODE_TLS_REJECT_UNAUTHORIZED=0

COPY package.json ./
RUN npm install --legacy-peer-deps

COPY . .
RUN npm run build

FROM nginx:alpine

COPY --from=builder /app/build /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 3000

CMD ["nginx", "-g", "daemon off;"]