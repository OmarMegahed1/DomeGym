using FluentAssertions;

using GymManagement.Application.Common.Interfaces;
using GymManagement.Application.Subscriptions.Queries.ListSubscriptions;
using GymManagement.Domain.AdminAggregate;
using GymManagement.Domain.SubscriptionAggregate;

using Xunit;

namespace GymManagement.Application.UnitTests.Subscriptions;

public class ListSubscriptionsQueryHandlerTests
{
    [Fact]
    public async Task Handle_WhenAdminHasSubscription_ShouldReturnOnlyThatAdminsSubscription()
    {
        // Arrange
        var userId = Guid.NewGuid();
        var admin = new Admin(userId, id: Guid.NewGuid());
        var subscription = new Subscription(SubscriptionType.Pro, admin.Id);
        admin.SetSubscription(subscription);

        var otherAdmin = new Admin(Guid.NewGuid(), id: Guid.NewGuid());
        var otherSubscription = new Subscription(SubscriptionType.Free, otherAdmin.Id);
        otherAdmin.SetSubscription(otherSubscription);

        var handler = new ListSubscriptionsQueryHandler(
            new FakeAdminsRepository([admin, otherAdmin]),
            new FakeSubscriptionsRepository([subscription, otherSubscription]));

        // Act
        var result = await handler.Handle(new ListSubscriptionsQuery(userId), CancellationToken.None);

        // Assert
        result.IsError.Should().BeFalse();
        result.Value.Should().ContainSingle().Which.Id.Should().Be(subscription.Id);
    }

    [Fact]
    public async Task Handle_WhenUserHasNoAdminProfile_ShouldReturnEmptyList()
    {
        // Arrange
        var otherAdmin = new Admin(Guid.NewGuid(), id: Guid.NewGuid());
        var otherSubscription = new Subscription(SubscriptionType.Free, otherAdmin.Id);
        otherAdmin.SetSubscription(otherSubscription);

        var handler = new ListSubscriptionsQueryHandler(
            new FakeAdminsRepository([otherAdmin]),
            new FakeSubscriptionsRepository([otherSubscription]));

        // Act
        var result = await handler.Handle(new ListSubscriptionsQuery(Guid.NewGuid()), CancellationToken.None);

        // Assert
        result.IsError.Should().BeFalse();
        result.Value.Should().BeEmpty();
    }

    [Fact]
    public async Task Handle_WhenAdminHasNoSubscription_ShouldReturnEmptyList()
    {
        // Arrange
        var userId = Guid.NewGuid();
        var admin = new Admin(userId, id: Guid.NewGuid());

        var otherAdmin = new Admin(Guid.NewGuid(), id: Guid.NewGuid());
        var otherSubscription = new Subscription(SubscriptionType.Starter, otherAdmin.Id);
        otherAdmin.SetSubscription(otherSubscription);

        var handler = new ListSubscriptionsQueryHandler(
            new FakeAdminsRepository([admin, otherAdmin]),
            new FakeSubscriptionsRepository([otherSubscription]));

        // Act
        var result = await handler.Handle(new ListSubscriptionsQuery(userId), CancellationToken.None);

        // Assert
        result.IsError.Should().BeFalse();
        result.Value.Should().BeEmpty();
    }

    private sealed class FakeAdminsRepository : IAdminsRepository
    {
        private readonly List<Admin> _admins;

        public FakeAdminsRepository(IEnumerable<Admin> admins)
        {
            _admins = admins.ToList();
        }

        public Task AddAdminAsync(Admin admin)
        {
            _admins.Add(admin);
            return Task.CompletedTask;
        }

        public Task<Admin?> GetByIdAsync(Guid adminId)
        {
            return Task.FromResult(_admins.FirstOrDefault(admin => admin.Id == adminId));
        }

        public Task<Admin?> GetByUserIdAsync(Guid userId)
        {
            return Task.FromResult(_admins.FirstOrDefault(admin => admin.UserId == userId));
        }

        public Task UpdateAsync(Admin admin)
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
