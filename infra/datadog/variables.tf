variable "datadog_site" {
  type        = string
  default     = "datadoghq.eu"
  description = "Match DD_SITE in .env and the site where your account lives."
  validation {
    condition     = contains(["datadoghq.eu", "datadoghq.com", "us3.datadoghq.com", "us5.datadoghq.com", "ap1.datadoghq.com", "ap2.datadoghq.com", "uk1.datadoghq.com"], var.datadog_site)
    error_message = "Select your Datadog site domain, without https:// or app."
  }
}

variable "env" {
  type        = string
  default     = "local"
  description = "Must match DD_ENV in .env."
  validation {
    condition     = can(regex("^[a-z][a-z0-9_-]{0,31}$", var.env))
    error_message = "Use lowercase letters, numbers, underscore or hyphen; start with a letter."
  }
}

variable "alert_email" {
  type        = string
  description = "Recipient of alert and recovery emails."
  validation {
    condition     = can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", var.alert_email))
    error_message = "Provide a valid email address."
  }
}

variable "latency_threshold_ms" {
  type        = number
  default     = 500
  description = "Alert when a route's p95 over the last 5 minutes exceeds this duration in ms."
  validation {
    condition     = var.latency_threshold_ms > 0
    error_message = "Latency threshold must be positive."
  }
}

variable "error_count_threshold" {
  type        = number
  default     = 5
  description = "Alert when a route has MORE than this many HTTP 5xx responses in 5 minutes."
  validation {
    condition     = var.error_count_threshold >= 0 && floor(var.error_count_threshold) == var.error_count_threshold
    error_message = "Error count threshold must be a non-negative integer."
  }
}
