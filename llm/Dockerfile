# syntax=docker/dockerfile:1
# Servidor de IA local: llama.cpp compilado en la propia máquina (usa las
# instrucciones que tenga su CPU) sobre Alpine. Sustituye a Ollama: decenas de
# MB en lugar de varios GB. Compilar tarda bastante en un Atom; se hace una vez.
FROM alpine:3.24 AS build
RUN apk add --no-cache g++ cmake make git linux-headers
RUN git clone --depth 1 --branch v1.2.0 https://github.com/ggml-org/llama.cpp /src
RUN cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
      -DGGML_NATIVE=ON -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF \
      -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_UI=OFF \
 && cmake --build /build --target llama-server -j "${TRABAJOS:-1}" \
 && strip /build/bin/llama-server

FROM alpine:3.24
RUN apk upgrade --no-cache && apk add --no-cache libstdc++ libgomp
COPY --from=build /build/bin/llama-server /usr/local/bin/llama-server
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["llama-server"]
