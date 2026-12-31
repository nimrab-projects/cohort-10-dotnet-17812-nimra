using Microsoft.AspNetCore.SignalR;
using TaskFlow.API.Hubs;

namespace TaskFlow.API.Services;

public interface ITaskRealtimeNotifier
{
    Task TaskChangedAsync(CancellationToken cancellationToken = default);
}

public sealed class TaskRealtimeNotifier(IHubContext<TaskHub> hubContext) : ITaskRealtimeNotifier
{
    public Task TaskChangedAsync(CancellationToken cancellationToken = default) =>
        hubContext.Clients.All.SendAsync("TaskChanged", cancellationToken);
}
