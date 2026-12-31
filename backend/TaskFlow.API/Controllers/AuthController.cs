using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using TaskFlow.API.Data;
using TaskFlow.API.DTOs;
using TaskFlow.API.Models;
using TaskFlow.API.Services;

namespace TaskFlow.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ITokenService _tokenService;
    private readonly IAuditService _audit;

    public AuthController(AppDbContext db, ITokenService tokenService, IAuditService audit)
    {
        _db = db;
        _tokenService = tokenService;
        _audit = audit;
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<ActionResult<AuthResponse>> GetCurrentUser(CancellationToken cancellationToken)
    {
        var claim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(claim, out var userId)) return Unauthorized();

        var user = await _db.Users.FirstOrDefaultAsync(item => item.Id == userId, cancellationToken);
        if (user == null) return Unauthorized();

        return Ok(new AuthResponse(
            string.Empty,
            user.Id,
            user.FullName,
            user.Email,
            user.Role));
    }

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register(RegisterRequest req, CancellationToken cancellationToken)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        if (await _db.Users.AnyAsync(u => u.Email == email, cancellationToken))
            return Conflict(new { message = "Email is already registered." });

        var user = new User
        {
            FullName = req.FullName.Trim(),
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password),
            Role = "User"
        };

        _db.Users.Add(user);
        await _db.SaveChangesAsync(cancellationToken);
        await _audit.LogAsync(user.Id, user.FullName, "User Registered", "User", $"Registered {user.Email}.", cancellationToken);

        var token = _tokenService.CreateToken(user);
        return Ok(new AuthResponse(token, user.Id, user.FullName, user.Email, user.Role));
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest req, CancellationToken cancellationToken)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (user == null || !BCrypt.Net.BCrypt.Verify(req.Password, user.PasswordHash))
            return Unauthorized(new { message = "Invalid email or password." });

        await _audit.LogAsync(user.Id, user.FullName, "User Login", "User", $"{user.Role} signed in.", cancellationToken);
        var token = _tokenService.CreateToken(user);
        return Ok(new AuthResponse(token, user.Id, user.FullName, user.Email, user.Role));
    }
}
