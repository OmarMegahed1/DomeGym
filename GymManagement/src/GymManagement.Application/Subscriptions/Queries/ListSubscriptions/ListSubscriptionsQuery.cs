using ErrorOr;

using GymManagement.Domain.SubscriptionAggregate;

using MediatR;

namespace GymManagement.Application.Subscriptions.Queries.ListSubscriptions;

public record ListSubscriptionsQuery(Guid UserId) : IRequest<ErrorOr<List<Subscription>>>;
