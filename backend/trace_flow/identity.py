def is_manager(user):
    return bool(user.is_staff or user.is_superuser)


def can_manage_users(user):
    return user.is_authenticated and user.is_active and is_manager(user)


def can_manage_batches(user):
    return user.is_authenticated and user.is_active and is_manager(user)


def person_label(user):
    return user.get_username()
