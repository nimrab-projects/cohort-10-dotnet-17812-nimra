using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TaskFlow.API.Data;

namespace TaskFlow.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Admin")]
public class LogsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly string _logsFolder = Path.Combine(Directory.GetCurrentDirectory(), "Logs");

    public LogsController(AppDbContext db) => _db = db;

    [HttpGet("audit")]
    public async Task<IActionResult> GetAuditLogs([FromQuery] int take = 25, CancellationToken cancellationToken = default)
    {
        take = Math.Clamp(take, 1, 500);
        var logs = await _db.AuditLogs
            .OrderByDescending(l => l.Timestamp)
            .Take(take)
            .ToListAsync(cancellationToken);
        return Ok(logs);
    }

    [HttpGet("download")]
    public IActionResult DownloadLatestLog()
    {
        if (!Directory.Exists(_logsFolder))
            return NotFound(new { message = "Logs folder not found." });

        var latestFile = new DirectoryInfo(_logsFolder)
            .GetFiles("*.txt")
            .OrderByDescending(f => f.LastWriteTime)
            .FirstOrDefault();

        if (latestFile == null)
            return NotFound(new { message = "No log files generated yet." });

        var stream = new FileStream(latestFile.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        return File(stream, "text/plain", latestFile.Name);
    }
}
