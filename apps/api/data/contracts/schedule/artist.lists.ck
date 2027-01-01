options {
    keys: {
        area: schedule
    }
    services: {
        ArtistListService: "#src/modules/schedule/artist.list.service.js"
    }
    security: {
        # The floor is the WRITE end, as on the festivals: a route added without its own block inherits
        # the tighter gate. The read overrides it downward.
        policy: platform.manage
    }
}

# Every write answers the whole list, as the festivals do, because a console holding one row is holding a
# list it has to refetch anyway.

operation /artist-lists: {
    get: { # Every list of artists a show can play from, by name, each saying which of its artists the library holds nothing by
        name: List artist lists
        service: ArtistListService.list
        security: {
            policy: platform.view
        }
        response: {
            200: {
                application/json: ArtistLists
            }
        }
    }
    post: { # Adds a list of artists. Nothing plays from it until a show uses it. Refused when another list has the name
        name: Add an artist list
        service: ArtistListService.add
        request: {
            application/json: ArtistList
        }
        response: {
            200: {
                application/json: ArtistLists
            }
            409:
        }
    }
}

operation /artist-lists/{id}: {
    params: {
        id: uuid
    }

    put: { # Replaces a list's name and everyone on it. A show using it plays from the new one from its next refill
        name: Change an artist list
        service: ArtistListService.change
        request: {
            application/json: ArtistList
        }
        response: {
            200: {
                application/json: ArtistLists
            }
            404:
            409:
        }
    }

    delete: { # Removes a list. A show that used it carries on with its brief and its other lists
        name: Remove an artist list
        service: ArtistListService.remove
        response: {
            200: {
                application/json: ArtistLists
            }
            404:
        }
    }
}
