import React, { useState, useEffect, useCallback } from 'react';
import api from '../../services/api.ts';
import { Room } from '../../types';
import { useAuth } from '../../contexts/AuthContext.tsx';
import toast from 'react-hot-toast';

interface RoomListProps {
  selectedRoom: Room | null;
  onSelectRoom: (room: Room | null) => void;
}

export const RoomList: React.FC<RoomListProps> = ({ selectedRoom, onSelectRoom }) => {
  const { token, user, logout } = useAuth();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinByIdModal, setShowJoinByIdModal] = useState(false);
  const [newRoom, setNewRoom] = useState({ name: '', description: '', is_private: false, password: '' });
  const [joinRoomIdInput, setJoinRoomIdInput] = useState('');
  const [joinRoomPasswordInput, setJoinRoomPasswordInput] = useState('');

  const fetchRooms = useCallback(async () => {
    if (!token) return;
    try {
      const response = await api.get<Room[]>('/rooms/mine');
      const fetchedRooms = response.data || [];
      setRooms(fetchedRooms);
      return fetchedRooms;
    } catch (error) {
      console.error('Failed to fetch rooms:', error);
      setRooms([]);
    }
  }, [token]);

  // Слушаем событие удаления комнаты
  useEffect(() => {
    const handleRoomDeleted = () => fetchRooms();
    window.addEventListener('roomDeleted', handleRoomDeleted);
    return () => window.removeEventListener('roomDeleted', handleRoomDeleted);
  }, [fetchRooms]);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  // Автовосстановление последней комнаты
  useEffect(() => {
    if (rooms.length === 0) return;
    if (selectedRoom) return;
    const savedId = localStorage.getItem('selectedRoomId');
    if (savedId) {
      const room = rooms.find(r => r.id === parseInt(savedId));
      if (room) {
        onSelectRoom(room);
        return;
      }
    }
    onSelectRoom(rooms[0]);
  }, [rooms, selectedRoom, onSelectRoom]);

  const selectAndSaveRoom = (room: Room) => {
    localStorage.setItem('selectedRoomId', String(room.id));
    onSelectRoom(room);
  };

  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    toast.loading('Creating room...', { id: 'createRoom' });
    try {
      await api.post('/rooms/create', newRoom);
      toast.success(`Room "${newRoom.name}" created successfully!`, { id: 'createRoom', duration: 3000, icon: '✨' });
      setShowCreateModal(false);
      setNewRoom({ name: '', description: '', is_private: false, password: '' });
      fetchRooms();
    } catch (error: any) {
      toast.error('Failed to create room: ' + (error.response?.data || 'Unknown error'), { id: 'createRoom' });
    }
  };

  const joinRoomById = async () => {
    const roomId = parseInt(joinRoomIdInput);
    if (isNaN(roomId)) {
      toast.error('Invalid room ID.');
      return;
    }
    toast.loading('Joining room...', { id: 'joinPrivate' });
    try {
      await api.post('/rooms/join', { room_id: roomId, password: joinRoomPasswordInput });
      toast.success('Joined room!', { id: 'joinPrivate', duration: 2000, icon: '🔑' });
      const fetchedRooms = await fetchRooms();
      const room = fetchedRooms?.find(r => r.id === roomId);
      if (room) selectAndSaveRoom(room);
      setShowJoinByIdModal(false);
      setJoinRoomIdInput('');
      setJoinRoomPasswordInput('');
    } catch (error: any) {
      toast.error('Failed to join room.', { id: 'joinPrivate' });
    }
  };

  return (
    <>
      <div className="w-80 bg-white border-r flex flex-col">
        <div className="p-4 border-b bg-gradient-to-r from-blue-50 to-purple-50">
          <h2 className="text-lg font-semibold text-gray-800 mb-2">Chat Rooms</h2>
          <div className="flex gap-2">
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition text-sm font-medium"
            >
              + Create Room
            </button>
            <button
              onClick={() => setShowJoinByIdModal(true)}
              className="flex-1 bg-green-600 text-white py-2 rounded-lg hover:bg-green-700 transition text-sm font-medium"
            >
              🔑 Join by ID
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {rooms.length === 0 ? (
            <div className="p-8 text-center text-gray-500">
              <p>No rooms yet</p>
              <p className="text-sm mt-2">Create a room or join by ID.</p>
            </div>
          ) : (
            rooms.map((room) => (
              <div
                key={room.id}
                onClick={() => selectAndSaveRoom(room)}
                className={`p-4 cursor-pointer hover:bg-gray-50 transition border-b ${
                  selectedRoom?.id === room.id ? 'bg-blue-50 border-r-4 border-r-blue-600' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-gray-800">{room.name}</h3>
                      {room.is_private && (
                        <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full">🔒 Private</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-gray-400">ID: {room.id}</span>
                      <span className="text-xs text-gray-300">•</span>
                      <span className="text-xs text-gray-400">👥 {room.member_count || 0} members</span>
                    </div>
                    <p className="text-sm text-gray-500 truncate mt-1">{room.description || 'No description'}</p>
                  </div>
                  {room.is_private && (
                    <svg className="w-5 h-5 text-yellow-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6-4h12m-6 0v-4m-6 4h12" />
                    </svg>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t p-4 bg-gray-50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white font-bold">
                {user?.username?.[0]?.toUpperCase() || '?'}
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-gray-800 truncate">{user?.username}</p>
                <p className="text-xs text-gray-500 truncate">{user?.email}</p>
              </div>
            </div>
            <button
              onClick={logout}
              className="p-2 rounded-lg hover:bg-gray-200 transition text-gray-600"
              title="Logout"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Модальное окно создания комнаты */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h2 className="text-xl font-bold mb-4">Create New Room</h2>
            <form onSubmit={createRoom}>
              <input
                type="text"
                placeholder="Room Name"
                value={newRoom.name}
                onChange={(e) => setNewRoom({ ...newRoom, name: e.target.value })}
                className="w-full mb-3 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                required
              />
              <textarea
                placeholder="Description (optional)"
                value={newRoom.description}
                onChange={(e) => setNewRoom({ ...newRoom, description: e.target.value })}
                className="w-full mb-3 px-4 py-2 border rounded-lg"
                rows={3}
              />
              <label className="flex items-center mb-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newRoom.is_private}
                  onChange={(e) => setNewRoom({ ...newRoom, is_private: e.target.checked })}
                  className="mr-2"
                />
                <span>Private Room (requires password)</span>
              </label>
              {newRoom.is_private && (
                <input
                  type="password"
                  placeholder="Room Password"
                  value={newRoom.password}
                  onChange={(e) => setNewRoom({ ...newRoom, password: e.target.value })}
                  className="w-full mb-3 px-4 py-2 border rounded-lg"
                  required
                />
              )}
              <div className="flex justify-end space-x-3">
                <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 border rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg">Create</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showJoinByIdModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <div className="text-center mb-4">
              <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6-4h12m-6 0v-4m-6 4h12" />
                </svg>
              </div>
              <h2 className="text-xl font-bold">Join by Room ID</h2>
              <p>Enter the room ID and, if private, its password</p>
            </div>
            <input
              type="number"
              placeholder="Room ID"
              value={joinRoomIdInput}
              onChange={(e) => setJoinRoomIdInput(e.target.value)}
              className="w-full mb-3 px-4 py-2 border rounded-lg"
            />
            <input
              type="password"
              placeholder="Room Password (if private)"
              value={joinRoomPasswordInput}
              onChange={(e) => setJoinRoomPasswordInput(e.target.value)}
              className="w-full mb-4 px-4 py-2 border rounded-lg"
            />
            <div className="flex justify-end space-x-3">
              <button onClick={() => setShowJoinByIdModal(false)} className="px-4 py-2 border rounded-lg">Cancel</button>
              <button onClick={joinRoomById} className="px-4 py-2 bg-green-600 text-white rounded-lg">Join Room</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};