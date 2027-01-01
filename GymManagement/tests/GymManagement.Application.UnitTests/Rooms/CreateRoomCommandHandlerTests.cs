using ErrorOr;

using FluentAssertions;

using GymManagement.Application.Common.Interfaces;
using GymManagement.Application.Rooms.Commands.CreateRoom;
using GymManagement.Domain.GymAggregate;
using GymManagement.Domain.SubscriptionAggregate;

using Xunit;

namespace GymManagement.Application.UnitTests.Rooms;

public class CreateRoomCommandHandlerTests
{
    [Fact]
    public async Task Handle_WhenSubscriptionIsMissing_ShouldReturnNotFoundInsteadOfUnexpected()
    {
        // Arrange: the Gym exists but its Subscription row is gone.
        var gym = new Gym("Gym A", maxRooms: 1, subscriptionId: Guid.NewGuid(), id: Guid.NewGuid());
        var handler = new CreateRoomCommandHandler(
            new FakeSubscriptionsRepository([]),
            new FakeGymsRepository([gym]));

        // Act
        var result = await handler.Handle(
            new CreateRoomCommand(gym.Id, "Studio 1"),
            CancellationToken.None);

        // Assert: a missing Subscription is a not-found condition (404), not a 500.
        result.IsError.Should().BeTrue();
        result.FirstError.Type.Should().Be(ErrorType.NotFound);
    }

    [Fact]
    public async Task Handle_WhenGymAndSubscriptionExist_ShouldCreateRoomAndAddItToTheGym()
    {
        // Arrange
        var subscription = new Subscription(SubscriptionType.Free, adminId: Guid.NewGuid());
        var gym = new Gym("Gym A", maxRooms: 5, subscription.Id, id: Guid.NewGuid());
        var gyms = new FakeGymsRepository([gym]);
        var handler = new CreateRoomCommandHandler(
            new FakeSubscriptionsRepository([subscription]),
            gyms);

        // Act
        var result = await handler.Handle(
            new CreateRoomCommand(gym.Id, "Studio 1"),
            CancellationToken.None);

        // Assert
        result.IsError.Should().BeFalse();
        result.Value.Name.Should().Be("Studio 1");
        gym.RoomIds.Should().Contain(result.Value.Id);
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

    private sealed class FakeSubscriptionsRepository : ISubscriptionsRepository
    {
        private readonly List<Subscription> _subscriptions;

        public FakeSubscriptionsRepository(IEnumerable<Subscription> subscriptions)
        {
            _subscriptions = subscriptions.ToList();
        }

        public Task AddSubscriptionAsync(Subscription subscription)
        {
            _subscriptions.Add(subscription);
            return Task.CompletedTask;
        }

        public Task<bool> ExistsAsync(Guid id)
        {
            return Task.FromResult(_subscriptions.Any(subscription => subscription.Id == id));
        }

        public Task<Subscription?> GetByIdAsync(Guid id)
        {
            return Task.FromResult(_subscriptions.FirstOrDefault(subscription => subscription.Id == id));
        }

        public Task<List<Subscription>> ListAsync()
        {
            return Task.FromResult(_subscriptions.ToList());
        }

        public Task UpdateAsync(Subscription subscription)
        {
            return Task.CompletedTask;
        }
    }
}
