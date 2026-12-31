using System.ComponentModel.DataAnnotations;

namespace TaskFlow.API.DTOs;

/// <summary>Payload for creating a regular user account.</summary>
public sealed record RegisterRequest(
    [Required, MaxLength(100)] string FullName,
    [Required, EmailAddress] string Email,
    [Required, MinLength(6)] string Password
);

/// <summary>Payload for authenticating an existing account.</summary>
public sealed record LoginRequest(
    [Required, EmailAddress] string Email,
    [Required] string Password
);

/// <summary>Authenticated account and bearer-token response.</summary>
public sealed record AuthResponse(string Token, int UserId, string FullName, string Email, string Role);
