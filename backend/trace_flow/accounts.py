from functools import wraps

from django.contrib.auth import get_user_model, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError, Q
from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_http_methods

from .api import authenticated, error, object_body
from .identity import can_manage_users, is_manager
from .models import Stage, StageApproval, StageRevertLog


def manager_required(view):
    @authenticated
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if not can_manage_users(request.user):
            return error("You do not have permission to manage accounts.", 403)
        return view(request, *args, **kwargs)

    return wrapped


def account_data(user):
    return {"id": user.pk, "username": user.get_username(),
            "is_active": user.is_active, "is_manager": is_manager(user)}


def checked_payload(request, fields):
    data = object_body(request)
    if not data.keys() <= fields:
        raise ValueError("One or more account fields cannot be changed here.")
    return data


def text(value, label, limit, *, strip=True):
    if not isinstance(value, str) or "\x00" in value:
        raise ValueError(f"Enter a valid {label}.")
    clean = value.strip() if strip else value
    if len(clean) > limit:
        raise ValueError(f"{label.capitalize()} must be at most {limit} characters.")
    try:
        clean.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValueError(f"Enter a valid {label}.") from exc
    return clean


def set_account_password(user, raw):
    password = text(raw, "password", 256, strip=False)
    if not password:
        raise ValueError("Enter a password.")
    validate_password(password, user)
    user.set_password(password)


def input_error(exc):
    return error(" ".join(exc.messages) if isinstance(exc, ValidationError) else str(exc))


@manager_required
@require_http_methods(["GET", "POST"])
def user_management(request):
    user_model = get_user_model()
    if request.method == "GET":
        users = user_model.objects.order_by("username")
        return JsonResponse({"users": [account_data(user) for user in users]})

    try:
        data = checked_payload(request, {"username", "password", "is_manager"})
        username = text(data.get("username"), "username", 150)
        username = user_model.normalize_username(username)
        username = user_model._meta.get_field("username").clean(username, None)
        make_manager = data.get("is_manager", False)
        if type(make_manager) is not bool:
            raise ValueError("Role selection must be true or false.")
        user = user_model(username=username, is_active=True, is_staff=make_manager, is_superuser=False)
        set_account_password(user, data.get("password"))
    except (ValidationError, ValueError) as exc:
        return input_error(exc)

    try:
        with transaction.atomic():
            user.save(force_insert=True)
    except IntegrityError:
        if user_model.objects.filter(username=username).exists():
            return error("That username is already in use.", 409)
        raise
    return JsonResponse(account_data(user), status=201)


@manager_required
@require_http_methods(["PATCH", "DELETE"])
def update_user(request, user_id):
    if user_id > 2**63 - 1:
        return error("Account not found.", 404)
    with transaction.atomic():
        user_model = get_user_model()
        user = user_model.objects.select_for_update().filter(pk=user_id).first()
        if user is None:
            return error("Account not found.", 404)
        if request.method == "DELETE":
            if is_manager(user):
                return error("Administrator accounts cannot be deleted. Change the role to Operator first if needed.", 403)
            has_references = (
                Stage.objects.filter(Q(responsible=user) | Q(responsible_users=user)).exists()
                or StageApproval.objects.filter(approved_by=user).exists()
                or StageRevertLog.objects.filter(reverted_by=user).exists()
            )
            if has_references:
                return error("This user has workflow stages or approval history and cannot be deleted. Deactivate the account instead.", 409)
            try:
                user.delete()
            except ProtectedError:
                return error("This user has workflow stages or approval history and cannot be deleted. Deactivate the account instead.", 409)
            return HttpResponse(status=204)
        if user.pk == request.user.pk or user.is_superuser:
            return error("You cannot edit your own role or superuser account here.", 403)
        was_manager = is_manager(user)
        try:
            data = checked_payload(request, {"password", "is_active", "is_manager"})
            fields = []
            next_active = user.is_active
            next_staff = user.is_staff
            if "is_active" in data:
                if type(data["is_active"]) is not bool:
                    raise ValueError("Active status must be true or false.")
                next_active = data["is_active"]
                user.is_active = next_active
                fields.append("is_active")
            if "is_manager" in data:
                if type(data["is_manager"]) is not bool:
                    raise ValueError("Role selection must be true or false.")
                next_staff = data["is_manager"]
                user.is_staff = next_staff
                fields.append("is_staff")
            if was_manager and (not next_active or not next_staff):
                other_active_admin = (
                    user_model.objects.filter(is_active=True)
                    .filter(Q(is_staff=True) | Q(is_superuser=True))
                    .exclude(pk=user.pk)
                    .exists()
                )
                if not other_active_admin:
                    return error("At least one active administrator is required.", 409)
            if "password" in data:
                set_account_password(user, data["password"])
                fields.append("password")
        except (ValidationError, ValueError) as exc:
            return input_error(exc)
        if fields:
            user.save(update_fields=fields)
    return JsonResponse(account_data(user))


@authenticated
@require_http_methods(["POST"])
def change_password(request):
    with transaction.atomic():
        user = get_user_model().objects.select_for_update().get(pk=request.user.pk)
        try:
            data = checked_payload(request, {"current_password", "password"})
            current = text(data.get("current_password"), "current password", 256, strip=False)
            if not user.is_active or not user.check_password(current):
                return error("The current password is incorrect.")
            set_account_password(user, data.get("password"))
        except (ValidationError, ValueError) as exc:
            return input_error(exc)
        user.save(update_fields=["password"])
    update_session_auth_hash(request, user)
    return HttpResponse(status=204)
