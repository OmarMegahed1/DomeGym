using ErrorOr;

using FluentAssertions;

using GymManagement.Application.Common.Interfaces;
using GymManagement.Application.Gyms.Queries.GetGym;
using GymManagement.Domain.GymAggregate;
using GymManagement.Domain.SubscriptionAggregate;

using Xunit;

namespace GymManagement.Application.UnitTests.Gyms;

public class GetGymQueryHandlerTests
{
    [Fact]
    public async Task Handle_WhenSubscriptionDoesNotExist_ShouldReturnNotFound()
    {
        // Arrange: the Gym exists, but the Subscription id does not.
        var gym = new Gym("Gym A", maxRooms: 1, subscriptionId: Guid.NewGuid(), id: Guid.NewGuid());
        var handler = new GetGymQueryHandler(
            new FakeGymsRepository([gym]),
            new FakeSubscriptionsRepository([]));

        // Act
        var result = await handler.Handle(
            new GetGymQuery(Guid.NewGuid(), gym.Id),
            CancellationToken.None);

        // Assert
        result.IsError.Should().BeTrue();
        result.FirstError.Type.Should().Be(ErrorType.NotFound);
    }

    [Fact]
    public async Task Handle_WhenSubscriptionAndGymExist_ShouldReturnTheGym()
    {
        // Arrange
        var subscription = new Subscription(SubscriptionType.Pro, adminId: Guid.NewGuid());
        var gym = new Gym("Gym A", maxRooms: 3, subscriptionId: subscription.Id, id: Guid.NewGuid());
        var handler = new GetGymQueryHandler(
            new FakeGymsRepository([gym]),
            new FakeSubscriptionsRepository([subscription]));

        // Act
        var result = await handler.Handle(
            new GetGymQuery(subscription.Id, gym.Id),
            CancellationToken.None);

        // Assert
        result.IsError.Should().BeFalse();
        result.Value.Id.Should().Be(gym.Id);
    }

    [Fact]
    public async Task Handle_WhenSubscriptionExistsButGymDoesNot_ShouldReturnNotFound()
    {
        // Arrange
        var subscription = new Subscription(SubscriptionType.Free, adminId: Guid.NewGuid());
        var handler = new GetGymQueryHandler(
            new FakeGymsRepository([]),
            new FakeSubscriptionsRepository([subscription]));

        // Act
        var result = await handler.Handle(
            new GetGymQuery(subscription.Id, Guid.NewGuid()),
            CancellationToken.None);

        // Assert
        result.IsError.Should().BeTrue();
        result.FirstError.Type.Should().Be(ErrorType.NotFound);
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
