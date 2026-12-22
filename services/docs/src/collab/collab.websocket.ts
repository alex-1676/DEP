import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Server } from 'node:http';
import crossws from 'crossws/adapters/node';
import type { Peer } from 'crossws';
import type { WebSocketLike } from '@hocuspocus/server';
import { CollabService } from './collab.service.js';

// 동시편집 WebSocket 주소. 프론트는 ws://서버:3000/collab 으로 접속
const COLLAB_PATH = '/collab';

// handleConnection()이 돌려주는 "Hocuspocus 쪽 연결 객체"의 타입 (라이브러리가 이름을 따로 안 내보내서 꺼내 씀)
type HocuspocusConnection = ReturnType<CollabService['hocuspocus']['handleConnection']>;

// Node WebSocket 타입: Hocuspocus가 요구하는 모양 + 'pong' 이벤트를 들을 수 있음
type NodeWebSocket = WebSocketLike & { on(event: 'pong', listener: () => void): void };


/**
 * 브라우저와 Hocuspocus를 잇는 WebSocket 입구.
 * 
 */
@Injectable()
export class CollabWebSocket implements OnApplicationBootstrap {
    private readonly logger = new Logger(CollabWebSocket.name);

    //브라우저 연결마다 Hocuspocus 연결 객체를 짝지어 모아두는 곳.
    private readonly connections = new WeakMap<Peer, HocuspocusConnection>();

    constructor(
        private readonly httpAdapterHost: HttpAdapterHost, // Nest가 쓰는 HTTP 서버(3000번)를 꺼내기 위함
        private readonly collabService: CollabService, //Hocuspocus 본체를 가진 서비스
    ){}

    // Nest가 모든 모듈을 만들고 나서 자동으로 호출 (OnApplicationBootstrap 인터페이스의 약속).
    onApplicationBootstrap(): void {
        const hocuspocus = this.collabService.hocuspocus;
        const ws = crossws({
            hooks: {
                open: (peer) => {
                    const socket = peer.websocket as NodeWebSocket;
                    const connection = hocuspocus.handleConnection(socket, peer.request);
                    this.connections.set(peer, connection);

                    //Hocuspocus는 주기적으로 ping을 보내 살아있나 확인함.
                    socket.on('pong', () => connection.touch());
                },
                // 메세지 도착 -> 그 브라우저의 hocuspocus 연결에 넘김
                message: (peer, message) => {
                    this.connections.get(peer)?.handleMessage(message.uint8Array());
                },
                close: (peer, event) => {
                    this.connections.get(peer)?.handleClose({ code: event.code ?? 1000, reason: event.reason ?? ''});
                    this.connections.delete(peer);
                },
                error: (peer, error) => {
                    this.logger.error(`WebSocket 에러 (peer${peer.id})`,error);
                },
            },
        });

        const httpServer: Server = this.httpAdapterHost.httpAdapter.getHttpServer();
        httpServer.on('upgrade', (request, socket, head) => {
            if (request.url?.startsWith(COLLAB_PATH)) {
                void ws.handleUpgrade(request, socket, head);
            } else {
                socket.destroy();
            }
        });
        this.logger.log(`동시 편집 WebSocket 대기 중: ${COLLAB_PATH}`);
    }
}