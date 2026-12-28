using ErrorOr;

using GymManagement.Application.Common.Interfaces;
using GymManagement.Domain.SubscriptionAggregate;

using MediatR;

namespace GymManagement.Application.Subscriptions.Queries.ListSubscriptions;

public class ListSubscriptionsQueryHandler : IRequestHandler<ListSubscriptionsQuery, ErrorOr<List<Subscription>>>
{
    private readonly IAdminsRepository _adminsRepository;
    private readonly ISubscriptionsRepository _subscriptionsRepository;

    public ListSubscriptionsQueryHandler(IAdminsRepository adminsRepository, ISubscriptionsRepository subscriptionsRepository)
    {
        _adminsRepository = adminsRepository;
        _subscriptionsRepository = subscriptionsRepository;
    }

    public async Task<ErrorOr<List<Subscription>>> Handle(ListSubscriptionsQuery request, CancellationToken cancellationToken)
    {
        var admin = await _adminsRepository.GetByUserIdAsync(request.UserId);

        if (admin is null || admin.SubscriptionId is null)
        {
            return new List<Subscription>();
        }

        var subscription = await _subscriptionsRepository.GetByIdAsync(admin.SubscriptionId.Value);

        if (subscription is null)
        {
            return new List<Subscription>();
        }

        return new List<Subscription> { subscription };
    }
}
