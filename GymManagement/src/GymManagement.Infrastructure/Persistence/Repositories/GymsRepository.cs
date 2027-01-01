using ErrorOr;

using GymManagement.Application.Common.Interfaces;
using GymManagement.Domain.GymAggregate;

using Microsoft.EntityFrameworkCore;

namespace GymManagement.Infrastructure.Persistence.Repositories;

public class GymsRepository : IGymsRepository
{
    private readonly GymManagementDbContext _dbContext;

    public GymsRepository(GymManagementDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task AddGymAsync(Gym gym)
    {
        await _dbContext.Gyms.AddAsync(gym);
        await _dbContext.SaveChangesAsync();
    }

    public async Task<bool> ExistsAsync(Guid id)
    {
        return await _dbContext.Gyms.AsNoTracking().AnyAsync(gym => gym.Id == id);
    }

    public async Task<Gym?> GetByIdAsync(Guid id)
    {
        return await _dbContext.Gyms.FirstOrDefaultAsync(gym => gym.Id == id);
    }

    public async Task<Gym?> GetByRoomIdAsync(Guid roomId)
    {
        // Room ids are persisted as a converted id-list column on the Gym
        // (there is no Rooms table in this service), so the match cannot be
        // translated to SQL; materialize the Gyms and match in memory.
        var gyms = await _dbContext.Gyms.ToListAsync();
        return gyms.FirstOrDefault(gym => gym.RoomIds.Contains(roomId));
    }

    public async Task<List<Gym>> ListSubscriptionGyms(Guid subscriptionId)
    {
        return await _dbContext.Gyms
            .Where(gym => gym.SubscriptionId == subscriptionId)
            .ToListAsync();
    }

    public async Task UpdateAsync(Gym gym)
    {
        _dbContext.Update(gym);
        await _dbContext.SaveChangesAsync();
    }
}
