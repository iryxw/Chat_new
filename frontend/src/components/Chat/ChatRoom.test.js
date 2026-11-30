import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import api from '../../services/api.ts';
import { ChatRoom } from './ChatRoom.tsx';

let mockConnected = true;
const mockAddHistory = jest.fn();
const mockSetCurrent = jest.fn();
const mockMessages = [];
jest.mock('../../services/api.ts', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('../../contexts/AuthContext.tsx', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
jest.mock('../../contexts/NotificationContext.tsx', () => ({ useNotifications: () => ({}) }));
jest.mock('../../contexts/WebSocketContext.tsx', () => ({
  useWebSocketContext: () => ({ connected: mockConnected, messages: mockMessages,
    addHistoryMessages: mockAddHistory, setCurrentRoomId: mockSetCurrent }),
}));
jest.mock('./RoomList.tsx', () => ({ RoomList: () => null }));
jest.mock('./MessageList.tsx', () => ({ MessageList: () => null }));
jest.mock('./MessageInput.tsx', () => ({ MessageInput: () => null }));
let root;
const room = id => ({ id, name: 'room', created_by: 1 });
async function render(id) {
  await act(async () => root.render(<ChatRoom selectedRoom={id ? room(id) : null} onSelectRoom={() => {}} />));
}
beforeEach(() => {
  jest.clearAllMocks(); mockConnected = true;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = jest.fn();
  api.get.mockResolvedValue({ data: [] });
  root = createRoot(document.createElement('div'));
});
afterEach(() => act(() => root.unmount()));
test('reloads history on room revisit and reconnect', async () => {
  await render(1); await render(2); await render(1);
  expect(api.get).toHaveBeenCalledTimes(3);
  mockConnected = false; await render(1);
  expect(api.get).toHaveBeenCalledTimes(3);
  mockConnected = true; await render(1);
  expect(api.get).toHaveBeenCalledTimes(4);
  expect(mockAddHistory).toHaveBeenCalledWith([]);
});
test('ignores the response from a room that was closed', async () => {
  let resolveFirst;
  api.get.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
  await render(1); await render(2);
  mockAddHistory.mockClear();
  await act(async () => resolveFirst({ data: [{ id: 99, content: 'old room' }] }));
  expect(mockAddHistory).not.toHaveBeenCalled();
});
test('retries failed history loading instead of caching the failure', async () => {
  jest.useFakeTimers();
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockRejectedValueOnce(new Error('offline'));
  try {
    await render(1);
    await act(async () => jest.advanceTimersByTime(3000));
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(mockAddHistory).toHaveBeenCalledWith([]);
  } finally { errorLog.mockRestore(); jest.useRealTimers(); }
});
