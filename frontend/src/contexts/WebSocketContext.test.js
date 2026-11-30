import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import toast from 'react-hot-toast';
import { WebSocketProvider, useWebSocketContext } from './WebSocketContext.tsx';

const mockShowNotification = jest.fn();
let mockEnabled = true;
jest.mock('./AuthContext.tsx', () => ({ useAuth: () => ({ token: 'test', user: { id: 1 } }) }));
jest.mock('./NotificationContext.tsx', () => ({
  useNotifications: () => ({ notificationsEnabled: mockEnabled, showNotification: mockShowNotification }),
}));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: jest.fn() }));

let socket, context, root, container;
class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 0;
  constructor() { socket = this; }
  send() {}
  close() { this.readyState = 3; }
}
function Probe() { context = useWebSocketContext(); return null; }
const message = { id: 11, type: 'message', room_id: 2, user_id: 2, username: 'other', content: 'hello', created_at: '2026-10-29T10:00:00Z' };
function receive(value) { act(() => socket.onmessage({ data: JSON.stringify(value) })); }
beforeEach(() => {
  jest.clearAllMocks();
  mockEnabled = true;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.WebSocket = FakeWebSocket;
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  container = document.createElement('div'); root = createRoot(container);
  act(() => root.render(<WebSocketProvider><Probe /></WebSocketProvider>));
  act(() => context.setCurrentRoomId(1));
});
afterEach(() => act(() => root.unmount()));
test('receives and notifies about another room without selecting it', () => {
  receive(message);
  expect(context.messages).toEqual([message]);
  expect(toast).toHaveBeenCalledWith(expect.stringContaining('room #2'), expect.any(Object));
});
test('uses system notification path for a hidden tab', () => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  receive(message);
  expect(mockShowNotification).toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
});
test('does not notify for own messages or an actively viewed room', () => {
  receive({ ...message, user_id: 1 });
  receive({ ...message, id: 12, room_id: 1 });
  expect(toast).not.toHaveBeenCalled();
  expect(mockShowNotification).not.toHaveBeenCalled();
});
test('respects disabled notifications while still receiving messages', () => {
  mockEnabled = false;
  act(() => root.render(<WebSocketProvider><Probe /></WebSocketProvider>));
  receive(message);
  expect(context.messages).toHaveLength(1);
  expect(toast).not.toHaveBeenCalled();
  expect(mockShowNotification).not.toHaveBeenCalled();
});
test('merges overlapping history and live messages once in chronological order', () => {
  receive(message);
  act(() => context.addHistoryMessages([
    message, { ...message, id: 10, created_at: '2026-10-29T09:00:00Z' },
  ]));
  receive(message);
  expect(context.messages.map(m => m.id)).toEqual([10, 11]);
});
