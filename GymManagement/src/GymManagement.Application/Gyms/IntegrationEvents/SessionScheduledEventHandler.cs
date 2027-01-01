using GymManagement.Application.Common.Interfaces;
using GymManagement.Domain.Common.EventualConsistency;

using MediatR;

using SharedKernel.IntegrationEvents;

using Throw;

namespace GymManagement.Application.Gyms.IntegrationEvents;

public class SessionScheduledEventHandler : INotificationHandler<SessionScheduledIntegrationEvent>
{
    private readonly IGymsRepository _gymsRepository;

    public SessionScheduledEventHandler(IGymsRepository gymsRepository)
    {
        _gymsRepository = gymsRepository;
    }

    public async Task Handle(SessionScheduledIntegrationEvent notification, CancellationToken cancellationToken)
    {
        // The event carries the Room id, not the Gym id: resolve the Gym that
        // owns the Room. Querying Gyms by the Room id as the Gym id always
        // returned null.
        var gym = await _gymsRepository.GetByRoomIdAsync(notification.RoomId);
        gym.ThrowIfNull();

        gym.AddTrainer(notification.TrainerId);
    }
}
