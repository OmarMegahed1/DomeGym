using FluentAssertions;

using GymManagement.Application.Common.Interfaces;
using GymManagement.Application.Gyms.IntegrationEvents;
using GymManagement.Domain.GymAggregate;
using GymManagement.Domain.RoomAggregate;

using SharedKernel.IntegrationEvents;

using Xunit;

namespace GymManagement.Application.UnitTests.Gyms.IntegrationEvents;

public class SessionScheduledEventHandlerTests
{
    [Fact]
    public async Task Handle_WhenRoomBelongsToAGym_ShouldAddTheTrainerToThatGym()
    {
        // Arrange: the event carries the Room id (not the Gym id).
        var gymId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var trainerId = Guid.NewGuid();

        var gym = new Gym("Gym A", maxRooms: 5, subscriptionId: Guid.NewGuid(), id: gymId);
        gym.AddRoom(new Room("Studio 1", gymId, maxDailySessions: 1, id: roomId));

        var handler = new SessionScheduledEventHandler(new FakeGymsRepository([gym]));

        // Act
        await handler.Handle(new SessionScheduledIntegrationEvent(roomId, trainerId), CancellationToken.None);

        // Assert: the Trainer was added to the Gym that owns the Room.
        gym.HasTrainer(trainerId).Should().BeTrue();
    }

    [Fact]
    public async Task Handle_WhenRoomIsUnknown_ShouldThrowTheExplicitGuard()
    {
        // Arrange: a Gym exists but does not own the event's Room.
        var gym = new Gym("Gym A", maxRooms: 5, subscriptionId: Guid.NewGuid());
        var handler = new SessionScheduledEventHandler(new FakeGymsRepository([gym]));

        // Act: the corrected lookup returns null; the explicit Throw guard
        // surfaces it (preserving the consumer's retry semantics) instead of
        // dereferencing a null Gym.
        var act = () => handler.Handle(
            new SessionScheduledIntegrationEvent(Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<ArgumentNullException>();
        gym.HasTrainer(Guid.NewGuid()).Should().BeFalse();
    }

    private sealed class FakeGymsRepository : IGymsRepository
    {
        private readonly List<Gym> _gyms;

        public FakeGymsRepository(IEnumerable<Gym> gyms)
        {
            _gyms = gyms.ToList();
        }

        public Task AddGymAsync(Gym gym)
        {
            _gyms.Add(gym);
            return Task.CompletedTask;
        }

        public Task<Gym?> GetByIdAsync(Guid id)
        {
            return Task.FromResult(_gyms.FirstOrDefault(gym => gym.Id == id));
        }

        public Task<Gym?> GetByRoomIdAsync(Guid roomId)
        {
            return Task.FromResult(_gyms.FirstOrDefault(gym => gym.HasRoom(roomId)));
        }

        public Task<bool> ExistsAsync(Guid id)
        {
            return Task.FromResult(_gyms.Any(gym => gym.Id == id));
        }

        public Task<List<Gym>> ListSubscriptionGyms(Guid subscriptionId)
        {
            return Task.FromResult(_gyms.Where(gym => gym.SubscriptionId == subscriptionId).ToList());
        }

        public Task UpdateAsync(Gym gym)
        {
            return Task.CompletedTask;
        }
    }
}
