using TaskFlow.API.Data;
using TaskFlow.API.Models;

namespace TaskFlow.API.Services;

public interface IAuditService
{
    Task LogAsync(int? userId, string userName, string action, string entityName, string details, CancellationToken cancellationToken = default);
}

public class AuditService : IAuditService
{
    private readonly AppDbContext _db;

    public AuditService(AppDbContext db) => _db = db;

    public async Task LogAsync(int? userId, string userName, string action, string entityName, string details, CancellationToken cancellationToken = default)
    {
        _db.AuditLogs.Add(new AuditLog
        {
            UserId = userId,
            UserName = userName,
            Action = action,
            EntityName = entityName,
            Details = details,
            Timestamp = DateTime.UtcNow
        });
        await _db.SaveChangesAsync(cancellationToken);
    }
}
